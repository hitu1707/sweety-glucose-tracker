FROM node:24-bookworm-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/

FROM base AS build
RUN npm ci
COPY frontend/ frontend/
COPY shared/ shared/
RUN npm run build

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
RUN npm ci --omit=dev --workspace @sweety/backend
COPY backend/src/ backend/src/
COPY shared/ shared/
COPY --from=build /app/frontend/dist/ frontend/dist/
USER node
EXPOSE 3000
CMD ["sh", "-c", "node backend/src/migrate.js && exec node backend/src/index.js"]
