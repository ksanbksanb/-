FROM node:22-alpine
WORKDIR /app
COPY . .
ENV HOST=0.0.0.0
ENV PORT=7860
# 数据落在 /app/服务端数据：挂持久卷后重启/重新部署都不丢
EXPOSE 7860
CMD ["node", "server.js"]
