FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --production

COPY . .

EXPOSE 2308

ENV PORT=2308

CMD ["node", "server.js"]
