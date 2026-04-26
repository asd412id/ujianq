FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install --omit=dev

FROM node:22-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends tini gosu \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN chown -R node:node /app \
  && chmod +x /app/docker-entrypoint.sh
USER node
EXPOSE 8000
ENTRYPOINT ["tini", "--", "/app/docker-entrypoint.sh"]
CMD ["node", "app.js"]
