# Stock Droguerías en un contenedor. No lleva claves: se pasan al arrancar (docker-compose.yml → env_file: .env).
FROM node:22-slim

ENV NODE_ENV=production EN_DOCKER=1 HOST=0.0.0.0 PORT=3000 TZ=America/Argentina/Buenos_Aires
WORKDIR /app

# Dependencias primero: esta capa se reutiliza mientras no cambie package.json.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY public ./public

# Los datos (usuarios, pedidos, catálogos, sesiones) viven en un volumen: sobreviven a actualizar la imagen.
RUN mkdir -p /app/datos && chown -R node:node /app/datos
VOLUME /app/datos
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/yo').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
