# WebDiet MCP com prévia em imagem (Chromium). Roda em qualquer host Docker grátis (Render, Hugging Face Spaces, Koyeb...).
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-dejavu-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV CHROME_PATH=/usr/bin/chromium NODE_ENV=production PORT=8787 SPEC_DIR=/data/specs
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY bin ./bin
COPY src ./src
COPY vendor ./vendor
RUN mkdir -p /data/specs && chown -R node:node /data
USER node
EXPOSE 8787
CMD ["node", "bin/http.js"]
