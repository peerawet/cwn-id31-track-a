FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine AS run
WORKDIR /app
ARG GIT_COMMIT=dev
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3430 HOSTNAME=0.0.0.0 GIT_COMMIT=${GIT_COMMIT}
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# db/init.ts อ่านไฟล์นี้ตอนรัน (standalone ไม่คัดลอกให้)
COPY --from=build /app/db/schema.sql ./db/schema.sql
RUN mkdir -p /data/uploads
EXPOSE 3430
CMD ["node", "server.js"]
