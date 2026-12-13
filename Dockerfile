FROM node:24-bookworm-slim
WORKDIR /app
COPY sync-service/package*.json ./sync-service/
RUN cd sync-service && npm ci --omit=dev --no-audit --no-fund
COPY . .
RUN mkdir /cache && chown node /cache
USER node
ENV PORT=3000 CAMPUS_DB=/cache/campus.sqlite
EXPOSE 3000
CMD ["node","sync-service/server.mjs"]
