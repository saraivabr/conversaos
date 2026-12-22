FROM node:24-slim
WORKDIR /app/servidor
COPY servidor/package.json servidor/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-fund && npm cache clean --force
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY examples/assistente ./examples/assistente
COPY docs/assets/simbolo.svg ./docs/assets/simbolo.svg
COPY servidor/*.js ./servidor/
RUN mkdir /dados && chown node:node /dados
ENV NODE_ENV=production DADOS=/dados ESCUTAR=0.0.0.0 PORTA=8080
USER node
VOLUME /dados
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:8080/saude').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--no-warnings", "servidor/index.js"]
