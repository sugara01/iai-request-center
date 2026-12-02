FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci --omit=dev

COPY . .

ENV NODE_ENV=production
ENV API_HOST=0.0.0.0
ENV API_PORT=3001

EXPOSE 3001

CMD ["npm", "start"]