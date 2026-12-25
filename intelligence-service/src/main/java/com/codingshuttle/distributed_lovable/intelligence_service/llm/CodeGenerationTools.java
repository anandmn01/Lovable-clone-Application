package com.codingshuttle.distributed_lovable.intelligence_service.llm;

import com.codingshuttle.distributed_lovable.intelligence_service.client.WorkspaceClient;
import com.codingshuttle.distributed_lovable.intelligence_service.security.CallerAuthContext;
import lombok.extern.slf4j.Slf4j;
import org.springframework.ai.tool.annotation.Tool;
import org.springframework.ai.tool.annotation.ToolParam;
import org.springframework.security.core.Authentication;

import java.util.ArrayList;
import java.util.List;

@Slf4j
public class CodeGenerationTools {

    private final Long projectId;
    private final WorkspaceClient workspaceClient;
    private final Authentication callerAuthentication;

    public CodeGenerationTools(Long projectId, WorkspaceClient workspaceClient) {
        this(projectId, workspaceClient, null);
    }

    public CodeGenerationTools(Long projectId, WorkspaceClient workspaceClient, Authentication callerAuthentication) {
        this.projectId = projectId;
        this.workspaceClient = workspaceClient;
        this.callerAuthentication = callerAuthentication;
    }

    @Tool(name = "read_files",
            description = "Read the content of files. Only input the file names present inside the FILE_TREE. DO NOT input any path which is not present under the FILE_TREE.")
    public List<String> readFiles(
            @ToolParam(description = "List of relative paths (e.g., ['src/App.tsx'])")
            List<String> paths
    ) {
        return CallerAuthContext.runWithAuthentication(callerAuthentication, () -> {
            List<String> result = new ArrayList<>();

            for (String path : paths) {
                String cleanPath = path.startsWith("/") ? path.substring(1) : path;

                log.info("Requested file: {}", cleanPath);

                String content = workspaceClient.getFileContent(projectId, cleanPath);

                result.add(String.format(
                        "--- START OF FILE: %s ---\n%s\n--- END OF FILE ---",
                        cleanPath, content
                ));
            }

            return result;
        });
    }
}
