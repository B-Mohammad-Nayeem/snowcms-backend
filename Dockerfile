FROM node:20-alpine AS builder
WORKDIR /app

# Install dependencies for React frontend and build
COPY package*.json ./
RUN npm install

COPY . .
RUN npm run build

# Production stage
FROM node:20-alpine
WORKDIR /app

# Copy package.json and install production dependencies only
COPY package*.json ./
RUN npm install --omit=dev

# Copy the server files and the built frontend
COPY server.js ./
COPY routes/ ./routes/
COPY services/ ./services/
COPY --from=builder /app/public ./public

# Set the environment variable for production
ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["node", "server.js"]
