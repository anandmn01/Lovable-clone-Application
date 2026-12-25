package com.codingshuttle.distributed_lovable.workspace_service.service.impl;

import com.codingshuttle.distributed_lovable.common_lib.error.ResourceNotFoundException;
import com.codingshuttle.distributed_lovable.workspace_service.entity.Project;
import com.codingshuttle.distributed_lovable.workspace_service.entity.ProjectFile;
import com.codingshuttle.distributed_lovable.workspace_service.repository.ProjectFileRepository;
import com.codingshuttle.distributed_lovable.workspace_service.repository.ProjectRepository;
import com.codingshuttle.distributed_lovable.workspace_service.service.ProjectTemplateService;
import io.minio.*;
import io.minio.messages.Item;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

import java.io.ByteArrayInputStream;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@RequiredArgsConstructor
@Service
@Slf4j
public class ProjectTemplateServiceImpl implements ProjectTemplateService {

    private final MinioClient minioClient;
    private final ProjectFileRepository projectFileRepository;
    private final ProjectRepository projectRepository;

    private static final String TEMPLATE_BUCKET = "starter-projects";
    private static final String TARGET_BUCKET = "projects";
    private static final String TEMPLATE_NAME = "react-vite-tailwind-daisyui-starter";
    private static final List<String> STARTER_TEMPLATE_FILES = List.of(
            "package.json",
            "vite.config.ts",
            "tsconfig.json",
            "index.html",
            "src/main.tsx",
            "src/index.css",
            "src/App.tsx"
    );


    @Override
    public void initializeProjectFromTemplate(Long projectId) {
        Project project = projectRepository.findById(projectId).orElseThrow(
                () -> new ResourceNotFoundException("Project", projectId.toString()));

        try {
            ensureBucketExists(TEMPLATE_BUCKET);
            ensureBucketExists(TARGET_BUCKET);
            seedStarterTemplateIfMissing();

            Iterable<Result<Item>> results = minioClient.listObjects(
                    ListObjectsArgs.builder()
                            .bucket(TEMPLATE_BUCKET)
                            .prefix(TEMPLATE_NAME + "/")
                            .recursive(true)
                            .build()
            );

            List<ProjectFile> filesToSave = new ArrayList<>(); // for metadata in postgres db

            for (Result<Item> result : results) {
                Item item = result.get();
                String sourceKey = item.objectName();

                String cleanPath = sourceKey.replaceFirst(TEMPLATE_NAME + "/", "");
                String destKey = projectId + "/" + cleanPath;

                minioClient.copyObject(
                        CopyObjectArgs.builder()
                                .bucket(TARGET_BUCKET)
                                .object(destKey)
                                .source(
                                        CopySource.builder()
                                                .bucket(TEMPLATE_BUCKET)
                                                .object(sourceKey)
                                                .build()
                                )
                                .build()
                );

                ProjectFile pf = ProjectFile.builder()
                        .project(project)
                        .path(cleanPath)
                        .minioObjectKey(destKey)
                        .createdAt(Instant.now())
                        .updatedAt(Instant.now())
                        .build();

                filesToSave.add(pf);
            }

            projectFileRepository.saveAll(filesToSave);

        } catch (Exception e) {
            throw new RuntimeException("Failed to initialize project from template", e);
        }

    }

    private void ensureBucketExists(String bucketName) throws Exception {
        if (!minioClient.bucketExists(BucketExistsArgs.builder().bucket(bucketName).build())) {
            minioClient.makeBucket(MakeBucketArgs.builder().bucket(bucketName).build());
        }
    }

    private void seedStarterTemplateIfMissing() throws Exception {
        Iterable<Result<Item>> existing = minioClient.listObjects(
                ListObjectsArgs.builder()
                        .bucket(TEMPLATE_BUCKET)
                        .prefix(TEMPLATE_NAME + "/")
                        .recursive(true)
                        .build()
        );
        if (existing.iterator().hasNext()) {
            return;
        }

        for (String relativePath : STARTER_TEMPLATE_FILES) {
            ClassPathResource resource = new ClassPathResource(
                    "starter-template/" + TEMPLATE_NAME + "/" + relativePath
            );
            byte[] content = resource.getContentAsByteArray();
            minioClient.putObject(
                    PutObjectArgs.builder()
                            .bucket(TEMPLATE_BUCKET)
                            .object(TEMPLATE_NAME + "/" + relativePath)
                            .stream(new ByteArrayInputStream(content), content.length, -1)
                            .contentType(ProjectFileServiceImpl.determineContentType(relativePath))
                            .build()
            );
        }
        log.info("Seeded {} starter files into MinIO bucket {}", STARTER_TEMPLATE_FILES.size(), TEMPLATE_BUCKET);
    }
}





















