# Etap 1: pełny obraz Node.js z npm, tylko do zainstalowania zależności (pg).
FROM registry.access.redhat.com/ubi9/nodejs-26:latest AS build

WORKDIR /opt/app-root/src
COPY --chown=1001:0 package.json package-lock.json ./
RUN npm ci --omit=dev

# Etap 2: lekki obraz uruchomieniowy, bez npm i narzędzi do budowania.
FROM registry.access.redhat.com/ubi9/nodejs-26-minimal:latest

WORKDIR /opt/app-root/src

# Prawa dla grupy 0: OpenShift uruchamia kontener z losowym UID w grupie root.
COPY --chown=1001:0 --from=build /opt/app-root/src/node_modules ./node_modules
COPY --chown=1001:0 package.json ./
COPY --chown=1001:0 src ./src

ENV PORT=8080
EXPOSE 8080

USER 1001

CMD ["node", "src/server.js"]
