# Wakawaka — start the dashboard server and open it in the browser.
#
#   make                # start (if not running) + open last 7 days
#   make START=2026-08-05 END=2026-08-11
#   make stop           # stop the server
#   make restart        # restart the server
#   make test           # run the test suite
#   make news FILE=test/fixtures/news-sample.json   # post a news payload

PORT ?= 8787

QUERY :=
ifdef START
QUERY := ?start=$(START)
ifdef END
QUERY := ?start=$(START)&end=$(END)
endif
endif
URL := http://localhost:$(PORT)/wakatime$(QUERY)

.DEFAULT_GOAL := up
.PHONY: up start open stop restart test news

up: start open

start:
	@if lsof -ti:$(PORT) >/dev/null 2>&1; then \
		echo "server already running on :$(PORT)"; \
	else \
		nohup node server.mjs >/dev/null 2>&1 & \
		sleep 1; \
		echo "server started on :$(PORT)"; \
	fi

open:
	@open "$(URL)"

stop:
	@kill $$(lsof -ti:$(PORT)) 2>/dev/null || true
	@echo "stopped"

restart: stop start

test:
	@node --test test/*.test.mjs

news:
	@curl -s -X POST http://localhost:$(PORT)/news \
	  -H 'content-type: application/json' \
	  --data-binary @$(FILE) > /dev/null && echo "posted $(FILE)"
