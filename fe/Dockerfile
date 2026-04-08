FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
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
