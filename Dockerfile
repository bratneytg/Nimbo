FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY shared ./shared
COPY public ./public
ENV PORT=8760 DATA_DIR=/app/data
EXPOSE 8760
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8760/healthz || exit 1
CMD ["node", "server/src/index.js"]
