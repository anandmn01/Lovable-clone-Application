FROM eclipse-temurin:21-jre
ARG SERVICE_NAME
WORKDIR /app
COPY ${SERVICE_NAME}/target/${SERVICE_NAME}-0.0.1-SNAPSHOT.jar app.jar
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
