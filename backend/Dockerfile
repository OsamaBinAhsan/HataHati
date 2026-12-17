FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY migrations ./migrations
COPY legal ./legal
COPY merchant-web ./merchant-web
COPY src ./src
COPY tsconfig.json ./
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER node
# Migrations run on every start (they only apply what is new).
CMD ["sh", "-c", "npx tsx src/migrate.ts && npx tsx src/main.ts"]
