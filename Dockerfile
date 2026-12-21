FROM node:22-alpine

RUN apk add --no-cache tzdata

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY tsconfig.json eslint.config.mjs vitest.config.ts ./
COPY src ./src
COPY tests ./tests

RUN npm run build

EXPOSE 3000

CMD ["npm", "start"]
