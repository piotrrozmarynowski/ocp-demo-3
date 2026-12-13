FROM registry.access.redhat.com/ubi9/nodejs-26-minimal:latest

WORKDIR /opt/app-root/src

# Prawa dla grupy 0: OpenShift uruchamia kontener z losowym UID w grupie root.
COPY --chown=1001:0 package.json ./
COPY --chown=1001:0 src ./src

ENV PORT=8080
# Tu w klastrze montowany jest PersistentVolumeClaim.
ENV DATA_DIR=/data
EXPOSE 8080

USER 1001

CMD ["node", "src/server.js"]
