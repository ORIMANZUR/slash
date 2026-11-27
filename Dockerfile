# The Slash server. Build: docker build -t slash .   Run: docker run -p 3000:3000 --env-file .env slash
FROM node:22-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY client ./client
COPY kit ./kit
COPY server ./server
COPY sites ./sites
COPY example ./example

# AI images are saved here.
RUN mkdir .cache && chown node:node .cache

ENV PORT=3000
EXPOSE 3000
USER node
CMD ["node", "--import", "tsx", "server/main.ts"]
