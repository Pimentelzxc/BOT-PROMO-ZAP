FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY back/package.json back/package.json
COPY front/package.json front/package.json
RUN npm ci --workspace front --include-workspace-root=false
COPY front front
RUN npm run build -w front

FROM nginx:stable-alpine
COPY front/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/front/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s CMD wget -q --spider http://127.0.0.1/ || exit 1
