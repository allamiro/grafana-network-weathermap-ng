FROM golang:1.27.5-alpine

WORKDIR /app

COPY go.mod ./
COPY go.sum ./

COPY *.go ./
COPY assets ./assets

RUN go mod tidy && go build -o /exporter

EXPOSE 8080

CMD [ "/exporter" ]