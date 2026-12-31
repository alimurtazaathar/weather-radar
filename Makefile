BACKEND_PORT ?= 8000
FRONTEND_PORT ?= 5173
E2E_PORT ?= 4173
export BACKEND_PORT E2E_PORT

.PHONY: setup run run-backend run-frontend migrate test test-backend test-browser \
	lint lint-backend lint-frontend format typecheck typecheck-backend \
	typecheck-frontend build check

setup:
	python3.15 -m venv backend/.venv
	backend/.venv/bin/pip install --quiet uv==0.14.0
	cd backend && .venv/bin/uv sync --locked --inexact
	cd frontend && npm ci
	cd frontend && npx playwright install chromium

run:
	@$(MAKE) -j2 run-backend run-frontend

run-backend:
	cd backend && .venv/bin/uv run --no-sync --env-file ../.env python manage.py runserver $(BACKEND_PORT)

run-frontend:
	cd frontend && npx vite --port $(FRONTEND_PORT) --strictPort

# Creates or updates the app's tables in the database named in .env.
migrate:
	cd backend && .venv/bin/uv run --no-sync --env-file ../.env python manage.py migrate

test:
	@$(MAKE) -j2 test-backend test-browser

test-backend:
	cd backend && .venv/bin/python -m pytest -q

test-browser:
	cd frontend && npm test

lint:
	@$(MAKE) -j2 lint-backend lint-frontend

lint-backend:
	cd backend && .venv/bin/ruff check . && .venv/bin/ruff format --check .

lint-frontend:
	cd frontend && npm run lint

format:
	cd backend && .venv/bin/ruff check --fix . && .venv/bin/ruff format .
	cd frontend && npm run format

typecheck:
	@$(MAKE) -j2 typecheck-backend typecheck-frontend

typecheck-backend:
	cd backend && .venv/bin/mypy .

typecheck-frontend:
	cd frontend && npm run typecheck

build:
	cd frontend && npm run build
	scripts/check-bundle-secrets.sh

# Every independent check at once. -k reports all failures, not just the first.
check:
	@$(MAKE) -k -j7 test-backend test-browser lint-backend lint-frontend \
		typecheck-backend typecheck-frontend build
