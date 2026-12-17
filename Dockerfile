FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY package.json ./
COPY server/package.json ./server/
COPY web/package.json ./web/
RUN npm install

COPY server ./server
COPY web ./web
RUN npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4173

COPY package.json ./
COPY server/package.json ./server/
COPY web/package.json ./web/
RUN npm install --omit=dev --workspace=@sandbox-studio/server

COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/web/dist ./web/dist

RUN mkdir -p /app/data /app/workspaces && chown -R node:node /app
USER node

EXPOSE 4173
CMD ["node", "server/dist/index.js"]
