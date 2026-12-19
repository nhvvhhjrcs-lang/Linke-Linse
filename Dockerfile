FROM node:22-slim
# ffmpeg wird gebraucht, wenn der Browser ein Video (z. B. iPhone-HEVC) nicht selbst lesen kann
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY public ./public
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "server.js"]
