FROM node:22-bookworm-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM node:22-bookworm-slim AS dependencies
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm uninstall --no-save --offline mysql-memory-server

FROM node:22-bookworm-slim
WORKDIR /app/backend
COPY --from=dependencies /app/backend/node_modules ./node_modules
COPY backend/server.js backend/schema.sql ./
COPY backend/services ./services
COPY backend/database ./database
COPY frontend/src/context/hi.json ../frontend/src/context/
COPY --from=frontend /app/frontend/dist ../frontend/dist
USER node
EXPOSE 5077
CMD ["node", "server.js"]
