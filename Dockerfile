FROM node:24-bookworm-slim
WORKDIR /app
CMD ["sh", "-c", "npm install && npm run dev"]
