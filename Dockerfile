FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js cofre.js ./
COPY cofre ./cofre
COPY public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
