FROM node:22-alpine AS base
WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/

RUN npm ci --workspace=@employeeops/shared --workspace=@employeeops/api

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api

RUN npm run build --workspace=@employeeops/shared && npm run build --workspace=@employeeops/api

EXPOSE 3001
CMD ["node", "apps/api/dist/server.js"]
