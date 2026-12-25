FROM golang:1.25-alpine AS build
WORKDIR /src
COPY . .
RUN go build -o /node .
FROM alpine:3.22
RUN mkdir /data && chown 1000 /data
COPY --from=build /node /node
USER 1000
ENTRYPOINT ["/node"]
