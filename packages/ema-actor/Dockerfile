FROM node:26-slim

WORKDIR /usr/src/app

COPY package.json ./
RUN node -e "const fs = require('node:fs'); const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')); delete pkg.dependencies['@espoem/ema-epar-scraper']; fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2));" \
	&& npm install --omit=dev --no-audit --no-fund

COPY .actor ./.actor
COPY dist-actor ./dist-actor

ENV NODE_ENV=production
ENV NODE_USE_ENV_PROXY=1
CMD ["node", "dist-actor/main.mjs"]
