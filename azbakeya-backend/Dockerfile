# syntax=docker/dockerfile:1
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY Azbakeya.slnx ./
COPY src/ src/
COPY Modules/ Modules/
COPY database/ database/
COPY tests/ tests/
RUN dotnet restore Azbakeya.slnx
RUN dotnet publish src/Azbakeya.Api/Azbakeya.Api.csproj -c Release -o /app/api --no-restore
RUN dotnet publish src/Azbakeya.Worker/Azbakeya.Worker.csproj -c Release -o /app/worker --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS api
WORKDIR /app
COPY --from=build /app/api ./
COPY --from=build /src/database ./database
ENV ASPNETCORE_URLS=http://+:8080 \
    ASPNETCORE_ENVIRONMENT=Production \
    Database__MigrationsPath=/app/database/migrations
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "Azbakeya.Api.dll"]

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS worker
WORKDIR /app
COPY --from=build /app/worker ./
ENV DOTNET_ENVIRONMENT=Production
USER $APP_UID
ENTRYPOINT ["dotnet", "Azbakeya.Worker.dll"]
