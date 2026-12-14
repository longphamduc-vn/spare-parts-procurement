# Build stage
FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY . .
# The operator console key is baked into the bundle; use a key with operator
# scopes only (never the admin key).
ARG VITE_API_KEY=test_api_key
ARG VITE_API_BASE_URL=/api/v1
ARG VITE_EMS_SIM_URL=/ems
ARG VITE_ENABLE_MOCKS=false
ENV VITE_API_KEY=$VITE_API_KEY \
    VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_EMS_SIM_URL=$VITE_EMS_SIM_URL \
    VITE_ENABLE_MOCKS=$VITE_ENABLE_MOCKS
RUN npm run build

# Production stage
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
