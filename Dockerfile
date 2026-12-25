FROM node:22-alpine AS app
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit
COPY . .
USER node
CMD ["node","--import","tsx","apps/api.ts"]

FROM app AS frontend
USER root
RUN npx vite build
FROM nginx:alpine AS web
COPY --from=frontend /app/dist /usr/share/nginx/html
