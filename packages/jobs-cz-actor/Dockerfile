FROM node:26-slim

WORKDIR /usr/src/app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY .actor ./.actor
COPY src ./src

ENV NODE_ENV=production
CMD ["node", "src/actor/main.ts"]
