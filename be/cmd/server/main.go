package main

import (
	"context"
	"log"

	"ujianq/backend/internal/app"
	"ujianq/backend/internal/runner"
)

func main() {
	cfg, err := app.LoadConfig()
	if err != nil {
		log.Fatal(err)
	}
	if err := runner.RunServer(context.Background(), cfg); err != nil {
		log.Fatal(err)
	}
}
