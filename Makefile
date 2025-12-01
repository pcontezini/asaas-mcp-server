SHELL := /bin/bash

.PHONY: setup fmt lint test dev

setup:
	npm install

fmt:
	npm run fmt

lint:
	npm run lint

test:
	npm test

dev:
	npm run dev
