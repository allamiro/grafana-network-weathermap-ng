# The demo data exporter: plain Node, built-in modules only (no npm install).
FROM node:24.24.0-alpine

WORKDIR /app

COPY exporter.js svg.js ./
COPY lib ./lib
COPY sim ./sim
COPY assets ./assets

USER node

EXPOSE 8080

CMD [ "node", "exporter.js" ]
