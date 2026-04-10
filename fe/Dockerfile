FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY ckeditor5 ./ckeditor5
RUN npm ci --include=dev
COPY . .
ARG REACT_APP_APPNAME=UjianQ
ARG REACT_APP_APPDESC="Platform Ujian Online Modern dan Mudah"
ARG REACT_APP_URL=/
ARG REACT_APP_BACKEND_URL=/api/v1
ARG GENERATE_SOURCEMAP=false
ENV REACT_APP_APPNAME=$REACT_APP_APPNAME \
    REACT_APP_APPDESC=$REACT_APP_APPDESC \
    REACT_APP_URL=$REACT_APP_URL \
    REACT_APP_BACKEND_URL=$REACT_APP_BACKEND_URL \
    GENERATE_SOURCEMAP=$GENERATE_SOURCEMAP \
    NODE_OPTIONS=--max-old-space-size=1536
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /app/build /usr/share/nginx/html
# SPA fallback: route all non-file requests to index.html
RUN printf 'server {\n  listen 80;\n  root /usr/share/nginx/html;\n  location / {\n    try_files $uri $uri/ /index.html;\n  }\n}\n' > /etc/nginx/conf.d/default.conf
