# Docker Compose files
DC=docker compose
COMPOSE_FILE=docker-compose.yml
COMPOSE_DEV_FILE=docker-compose.dev.yml
COMPOSE_FRONTEND_PROD_FILE=docker-compose.dev.frontend-prod.yml

# Default environment: prod, dev or dev-frontend-prod
ENV=prod

# Optional follow flag for logs
FOLLOW?=

# Colors for pretty output
GREEN=\033[0;32m
NC=\033[0m # No Color

# Compose file for the selected ENV
ifeq ($(ENV),dev)
COMPOSE=$(COMPOSE_DEV_FILE)
else ifeq ($(ENV),dev-frontend-prod)
COMPOSE=$(COMPOSE_FRONTEND_PROD_FILE)
else
COMPOSE=$(COMPOSE_FILE)
endif

.PHONY: help up down restart ps logs clean build dev prod frontend-prod prepare-release backup-db

help: ## Show this help menu
	@echo "Usage: make [TARGET] [ENV=prod|dev|dev-frontend-prod] [FOLLOW=f]"
	@echo "For logs: make logs [service_name] [ENV=prod|dev|dev-frontend-prod] [FOLLOW=f]"
	@echo ""
	@echo "Targets:"
	@awk '/^[a-zA-Z\-\_0-9]+:/ { \
		helpMessage = match(lastLine, /^## (.*)/); \
		if (helpMessage) { \
			helpCommand = substr($$1, 0, index($$1, ":")-1); \
			helpMessage = substr(lastLine, RSTART + 3, RLENGTH); \
			printf "  ${GREEN}%-15s${NC} %s\n", helpCommand, helpMessage; \
		} \
	} \
	{ lastLine = $$0 }' $(MAKEFILE_LIST)

## Start the containers
up:
	@echo "Starting $(ENV) environment ($(COMPOSE))..."
	@$(DC) -f $(COMPOSE) up -d

## Stop the containers
down:
	@echo "Stopping $(ENV) environment ($(COMPOSE))..."
	@$(DC) -f $(COMPOSE) down

## Restart the containers
restart: down up

## Show running containers
ps:
	@$(DC) -f $(COMPOSE) ps

## View container logs. Usage: make logs [service_name] [FOLLOW=f]
logs:
	@echo "Viewing logs in $(ENV) environment ($(COMPOSE))..."
	@$(DC) -f $(COMPOSE) logs $(if $(FOLLOW),-f) $(word 2,$(MAKECMDGOALS))

## Clean up containers, networks, and volumes
clean:
	@$(DC) -f $(COMPOSE) down -v --remove-orphans

## Build or rebuild containers
build:
	@$(DC) -f $(COMPOSE) build

## Switch to development environment
dev:
	@make up ENV=dev

## Switch to production environment
prod:
	@make up ENV=prod

## Generate a dev compose file that builds the production frontend from source
frontend-prod:
	@python3 scripts/transform_compose_frontend.py docker-compose.dev.yml $(COMPOSE_FRONTEND_PROD_FILE)
	@echo "${GREEN}Generated $(COMPOSE_FRONTEND_PROD_FILE). Start it with: make up ENV=dev-frontend-prod${NC}"

## Generate docker-compose.generated.yml from the dev compose file to compare with docker-compose.yml
prepare-release:
	@python3 scripts/transform_compose.py docker-compose.dev.yml docker-compose.generated.yml
	@echo "${GREEN}Compare it with docker-compose.yml, which keeps hand-maintained differences (for example the hardening settings):${NC}"
	@echo "  diff docker-compose.yml docker-compose.generated.yml"

## Create a database backup
backup-db:
	@echo "Creating database backup..."
	@sh ./scripts/backup-db.sh
	@echo "Backup completed. New restore.sql file created in services/postgres/db/"

# Special target to allow passing service name as argument
%:
	@:
