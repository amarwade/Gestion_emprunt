# syntax=docker/dockerfile:1
# Image de production d'EduLoan. sqlite3 fournit des binaires précompilés
# pour Debian (glibc) : on évite Alpine pour ne pas recompiler le module natif.
FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PORT=3000 \
    DB_FILE=/app/data/eduloan.sqlite

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.js ./
COPY src ./src
COPY public ./public
COPY data/migrations ./data/migrations

# La base vit dans un volume, inscriptible par l'utilisateur non root « node ».
RUN chown -R node:node /app/data
USER node
VOLUME ["/app/data"]

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
