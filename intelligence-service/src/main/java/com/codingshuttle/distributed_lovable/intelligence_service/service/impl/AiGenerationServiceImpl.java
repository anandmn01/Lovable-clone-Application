package com.codingshuttle.distributed_lovable.intelligence_service.service.impl;

import com.codingshuttle.distributed_lovable.common_lib.enums.ChatEventStatus;
import com.codingshuttle.distributed_lovable.common_lib.enums.ChatEventType;
import com.codingshuttle.distributed_lovable.common_lib.enums.MessageRole;
import com.codingshuttle.distributed_lovable.common_lib.error.ResourceNotFoundException;
import com.codingshuttle.distributed_lovable.common_lib.event.FileStoreRequestEvent;
import com.codingshuttle.distributed_lovable.common_lib.security.AuthUtil;
import com.codingshuttle.distributed_lovable.intelligence_service.client.WorkspaceClient;
import com.codingshuttle.distributed_lovable.intelligence_service.dto.chat.StreamResponse;
import com.codingshuttle.distributed_lovable.intelligence_service.entity.ChatEvent;
import com.codingshuttle.distributed_lovable.intelligence_service.entity.ChatMessage;
import com.codingshuttle.distributed_lovable.intelligence_service.entity.ChatSession;
import com.codingshuttle.distributed_lovable.intelligence_service.entity.ChatSessionId;
import com.codingshuttle.distributed_lovable.intelligence_service.llm.CodeGenerationTools;
import com.codingshuttle.distributed_lovable.intelligence_service.llm.FileTreeContextAdvisor;
import com.codingshuttle.distributed_lovable.intelligence_service.llm.LlmResponseParser;
import com.codingshuttle.distributed_lovable.intelligence_service.llm.PromptUtils;
import com.codingshuttle.distributed_lovable.intelligence_service.repository.ChatEventRepository;
import com.codingshuttle.distributed_lovable.intelligence_service.repository.ChatMessageRepository;
import com.codingshuttle.distributed_lovable.intelligence_service.repository.ChatSessionRepository;
import com.codingshuttle.distributed_lovable.intelligence_service.security.CallerAuthContext;
import com.codingshuttle.distributed_lovable.intelligence_service.service.AiGenerationService;
import com.codingshuttle.distributed_lovable.intelligence_service.service.UsageService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.metadata.Usage;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

@Service
@RequiredArgsConstructor
@Slf4j
public class AiGenerationServiceImpl implements AiGenerationService {

    private final ChatClient chatClient;
    private final AuthUtil authUtil;
    private final FileTreeContextAdvisor fileTreeContextAdvisor;
    private final ChatSessionRepository chatSessionRepository;
    private final LlmResponseParser llmResponseParser;
    private final ChatMessageRepository chatMessageRepository;
    private final ChatEventRepository chatEventRepository;
    private final UsageService usageService;
    private final WorkspaceClient workspaceClient;
    private final KafkaTemplate<String, Object> kafkaTemplate;


    @Override
    @PreAuthorize("@security.canEditProject(#projectId)")
    public Flux<StreamResponse> streamResponse(String userMessage, Long projectId) {

//        usageService.checkDailyTokensUsage();

        Long userId = authUtil.getCurrentUserId();
        ChatSession chatSession = createChatSessionIfNotExists(projectId, userId);

        Map<String, Object> advisorParams = Map.of(
                "userId", userId,
                "projectId", projectId
        );

        Authentication callerAuth = SecurityContextHolder.getContext().getAuthentication();
        StringBuilder fullResponseBuffer = new StringBuilder();
        CodeGenerationTools codeGenerationTools = new CodeGenerationTools(projectId, workspaceClient, callerAuth);

        AtomicReference<Long> startTime = new AtomicReference<>(System.currentTimeMillis());
        AtomicReference<Long> endTime = new AtomicReference<>(0L);
        AtomicReference<Usage> usageRef = new AtomicReference<>();

        return chatClient.prompt()
                .system(PromptUtils.CODE_GENERATION_SYSTEM_PROMPT)
                .user(userMessage)
                .tools(codeGenerationTools)
                .advisors(advisorSpec -> {
                            advisorSpec.params(advisorParams);
                            advisorSpec.advisors(fileTreeContextAdvisor);
                        }
                )
                .stream()
                .chatResponse()
                .doOnNext(response -> {
                    if (response.getResults() != null && !response.getResults().isEmpty()) {
                        String content = response.getResult().getOutput().getText();

                        if(content != null && !content.isEmpty() && endTime.get() == 0) { // first non-empty chunk received
                            endTime.set(System.currentTimeMillis());
                        }
                        if(response.getMetadata().getUsage() != null) {
                            usageRef.set(response.getMetadata().getUsage());
                        }
                        if (content != null) {
                            fullResponseBuffer.append(content);
                        }
                    }

                })
                .doOnSubscribe(subscription -> log.info("Subscribed to AI stream for projectId: {}, userId: {}", projectId, userId))
                .timeout(Duration.ofSeconds(120))
                .doOnComplete(() -> {
                    Schedulers.boundedElastic().schedule(() -> {
//                        parseAndSaveFiles(fullResponseBuffer.toString(), projectId);

                        long duration = endTime.get() > 0 ? (endTime.get() - startTime.get()) / 1000 : 0L;
                        finalizeChats(userMessage, chatSession, fullResponseBuffer.toString(), duration, usageRef.get(), userId);
                    });
                })
                .doOnError(error -> log.error("Error during streaming for projectId: {}", projectId, error))
                .map(response -> {
                    if (response.getResults() != null && !response.getResults().isEmpty()) {
                        String text = response.getResult().getOutput().getText();
                        return new StreamResponse(text != null ? text : "");
                    }
                    return new StreamResponse("");
                })
                .onErrorResume(error -> {
                    // Avoid triggering Tomcat's /error dispatch after SSE chunks have already committed the response
                    if (fullResponseBuffer.length() > 0) {
                        String safeError = error.getMessage() != null
                                ? error.getMessage().replace("<", "(").replace(">", ")")
                                : error.getClass().getSimpleName();
                        return Flux.just(new StreamResponse("\n<message phase=\"error\">Stream interrupted: " + safeError + "</message>"));
                    }
                    return Flux.error(error);
                })
                // Propagate JWT auth to Reactor threads for FileTreeContextAdvisor while keeping it out of logged advisorParams
                .contextWrite(ctx -> callerAuth != null ? ctx.put(CallerAuthContext.CONTEXT_KEY, callerAuth) : ctx)
                .subscribeOn(Schedulers.boundedElastic());
    }

    private void finalizeChats(String userMessage, ChatSession chatSession, String fullText, Long duration, Usage usage, Long userId) {
        Long projectId = chatSession.getId().getProjectId();

        if (usage != null && usage.getTotalTokens() != null) {
            usageService.recordTokenUsage(chatSession.getId().getUserId(), usage.getTotalTokens());
        }

        int promptTokens = (usage != null && usage.getPromptTokens() != null) ? usage.getPromptTokens() : 0;
        int completionTokens = (usage != null && usage.getCompletionTokens() != null) ? usage.getCompletionTokens() : 0;

        // Save the User message
        chatMessageRepository.save(
                ChatMessage.builder()
                        .chatSession(chatSession)
                        .role(MessageRole.USER)
                        .content(userMessage)
                        .tokensUsed(promptTokens)
                        .build()
        );

        ChatMessage assistantChatMessage = ChatMessage.builder()
                .role(MessageRole.ASSISTANT)
                .content("Assistant Message here...")
                .chatSession(chatSession)
                .tokensUsed(completionTokens)
                .build();

        assistantChatMessage = chatMessageRepository.save(assistantChatMessage);

        List<ChatEvent> chatEventList = llmResponseParser.parseChatEvents(fullText, assistantChatMessage);
        chatEventList.addFirst(ChatEvent.builder()
                        .type(ChatEventType.THOUGHT)
                        .status(ChatEventStatus.CONFIRMED)
                        .chatMessage(assistantChatMessage)
                        .content("Thought for "+duration+"s")
                        .sequenceOrder(0)
                .build());

        List<FileStoreRequestEvent> fileRequests = new ArrayList<>();
        chatEventList.stream()
                .filter(e -> e.getType() == ChatEventType.FILE_EDIT)
                .forEach(e -> {
                    String sagaId = UUID.randomUUID().toString();
                    e.setSagaId(sagaId);
                    fileRequests.add(new FileStoreRequestEvent(
                            projectId,
                            sagaId,
                            e.getFilePath(),
                            e.getContent(),
                            userId
                    ));
                });

        // Persist events before emitting Kafka messages so Saga responses never race ahead of DB writes
        chatEventRepository.saveAll(chatEventList);

        for (FileStoreRequestEvent fileStoreRequestEvent : fileRequests) {
            log.info("Storage request event sent: {}", fileStoreRequestEvent.filePath());
            kafkaTemplate.send("file-storage-request-event", "project-" + projectId, fileStoreRequestEvent);
        }
    }

    private ChatSession createChatSessionIfNotExists(Long projectId, Long userId) {
        ChatSessionId chatSessionId = new ChatSessionId(projectId, userId);
        ChatSession chatSession = chatSessionRepository.findById(chatSessionId).orElse(null);

        if(chatSession == null) {
            chatSession = ChatSession.builder()
                    .id(chatSessionId)
                    .build();

            chatSession = chatSessionRepository.save(chatSession);
        }
        return chatSession;
    }
}