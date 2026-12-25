package com.codingshuttle.distributed_lovable.intelligence_service.config;

import com.google.auth.oauth2.GoogleCredentials;
import com.google.genai.Client;
import com.google.genai.types.HttpOptions;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.client.advisor.SimpleLoggerAdvisor;
import org.springframework.ai.model.google.genai.autoconfigure.chat.GoogleGenAiConnectionProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.util.Assert;
import org.springframework.util.StringUtils;

import java.io.IOException;

@Configuration
public class AiConfig {

    private static final int GENAI_HTTP_TIMEOUT_MS = 120_000;

    @Bean
    public ChatClient chatClient(ChatClient.Builder builder) {
        return  builder
                .defaultAdvisors(
                        new SimpleLoggerAdvisor()
                )
                .build();
    }

    /**
     * Configures a finite OkHttp call timeout because the Google GenAI Java SDK defaults
     * connect, read, and write timeouts to 0 (infinite).
     */
    @Bean
    public Client googleGenAiClient(GoogleGenAiConnectionProperties connectionProperties) throws IOException {
        Client.Builder clientBuilder = Client.builder()
                .httpOptions(HttpOptions.builder().timeout(GENAI_HTTP_TIMEOUT_MS).build());

        if (StringUtils.hasText(connectionProperties.getApiKey())) {
            clientBuilder.apiKey(connectionProperties.getApiKey());
        } else {
            Assert.hasText(connectionProperties.getProjectId(), "Google GenAI project-id must be set!");
            Assert.hasText(connectionProperties.getLocation(), "Google GenAI location must be set!");
            clientBuilder
                    .project(connectionProperties.getProjectId())
                    .location(connectionProperties.getLocation())
                    .vertexAI(true);
            if (connectionProperties.getCredentialsUri() != null) {
                clientBuilder.credentials(
                        GoogleCredentials.fromStream(connectionProperties.getCredentialsUri().getInputStream())
                );
            }
        }

        return clientBuilder.build();
    }
}
