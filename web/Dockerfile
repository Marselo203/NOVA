# Railway: servicio aparte con raíz en /web. VITE_API_URL = URL pública del backend (se fija al compilar).
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG VITE_API_URL
ARG VITE_WHATSAPP
ARG VITE_INSTAGRAM
RUN npm run build

FROM caddy:2-alpine
COPY --from=build /app/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile
