FROM node:22-alpine AS base
WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/

RUN npm ci --workspace=@employeeops/shared --workspace=@employeeops/web

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web

RUN npm run build --workspace=@employeeops/shared && npm run build --workspace=@employeeops/web

EXPOSE 5173
CMD ["npx", "--workspace=@employeeops/web", "vite", "preview", "--host", "0.0.0.0", "--port", "5173"]
