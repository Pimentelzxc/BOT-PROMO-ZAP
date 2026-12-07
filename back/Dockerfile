FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY back/package.json back/package.json
COPY front/package.json front/package.json
RUN npm ci --workspace back --include-workspace-root=false
COPY back/tsconfig.json back/tsconfig.json
COPY back/src back/src
RUN npm run build -w back
RUN npm prune --omit=dev --workspace back --include-workspace-root=false

FROM node:24-bookworm-slim
ARG INSTALL_CHROMIUM=false
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
ENV NODE_ENV=production PORT=3001
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
RUN mkdir -p /app/state && chown node:node /app/state
COPY --from=build --chown=node:node /app/back/dist ./back/dist
COPY --from=build --chown=node:node /app/back/package.json ./back/package.json
RUN if [ "$INSTALL_CHROMIUM" = "true" ]; then npx playwright install --with-deps chromium && chmod -R a+rX /opt/playwright; fi
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "back/dist/index.js"]
