FROM node:22-alpine

RUN apk add --no-cache ffmpeg && mkdir -p /app/.cache/images /app/data/bug-uploads && chown -R node:node /app

WORKDIR /app

COPY --chown=node:node package.json server.js adminApi.js adminStore.js firebaseAdminAuth.js torrentStreamer.js torboxClient.js mediaProbe.js httpSecurity.js hlsManager.js imageProxy.js introDbProxy.js tmdbProxy.js searchIndex.js jacredProxy.js kodikProxy.js subtitleProxy.js bugReport.js ./

ENV NODE_ENV=production \
    PORT=3001

USER node

EXPOSE 3001

CMD ["node", "server.js"]
