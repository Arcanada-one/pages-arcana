FROM node:24-alpine AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.30.3 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
COPY mcp ./mcp
RUN pnpm build

FROM node:24-alpine AS runtime
ARG BUILD_SHA=dev
WORKDIR /app
ENV NODE_ENV=production
ENV BUILD_COMMIT=$BUILD_SHA
RUN corepack enable && corepack prepare pnpm@10.30.3 --activate && addgroup -S pages && adduser -S pages -G pages
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/mcp ./mcp
COPY config ./config
RUN mkdir -p /var/lib/pages-arcana && chown -R pages:pages /var/lib/pages-arcana /app
USER pages
EXPOSE 3810 3811
CMD ["node", "dist/src/server.js"]
