FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ENV BACKEND_API_URL=http://catalog:3001/api/v1
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build
ENV NODE_ENV=production
CMD ["sh", "-c", "npx next start -H 0.0.0.0 -p ${PORT:-5173}"]
