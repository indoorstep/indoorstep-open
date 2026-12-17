FROM node:20-alpine

WORKDIR /app

# Copy only the open-source standard, SDKs, offline viewer, continuity server, and sample packs
COPY packages ./packages
COPY spec ./spec
COPY viewer ./viewer
COPY server ./server
COPY packs ./packs

ENV NODE_ENV=production
ENV PORT=8787
ENV PACKS_DIR=/app/packs

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/v1/health >/dev/null 2>&1 || exit 1

USER node

CMD ["node", "server/open-server.js"]
