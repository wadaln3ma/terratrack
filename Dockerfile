# 1. Front end
FROM node:22-alpine AS web
WORKDIR /src
COPY web/package.json web/package-lock.json web/
RUN cd web && npm ci
COPY web/ web/
COPY src/TerraTrack.Api/appsettings.json src/TerraTrack.Api/appsettings.json
RUN cd web && npm run build

# 2. API
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY src/TerraTrack.Api/TerraTrack.Api.csproj src/TerraTrack.Api/
RUN dotnet restore src/TerraTrack.Api/TerraTrack.Api.csproj
COPY src/TerraTrack.Api/ src/TerraTrack.Api/
RUN dotnet publish src/TerraTrack.Api/TerraTrack.Api.csproj -c Release -o /app --no-restore

# 3. Runtime: the API serves the front end from wwwroot
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=api /app .
COPY --from=web /src/web/dist ./wwwroot
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080
ENTRYPOINT ["dotnet", "TerraTrack.Api.dll"]
