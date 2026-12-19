PYTHON := python3
PORT ?= 8080

.PHONY: help status validate shamela-demo build-data build-public test serve clean

help:
	@echo "Perintah ISNAD:"
	@echo "  make status        - Cek struktur folder, file sumber, dan tools lokal"
	@echo "  make validate      - Validasi sintaks Python dan sampel JSONL"
	@echo "  make shamela-demo  - Jalankan importer Shamela pada sample_v4"
	@echo "  make build-data    - Bangun data/output/web_data.json untuk app web"
	@echo "  make test          - Jalankan seluruh pemeriksaan dan demo"
	@echo "  make serve         - Jalankan web app lokal di http://127.0.0.1:$(PORT)"
	@echo "  make clean         - Hapus hasil sementara di data/output/"

status:
	$(PYTHON) run.py status

validate:
	$(PYTHON) run.py validate

shamela-demo:
	$(PYTHON) run.py shamela-demo

build-data:
	$(PYTHON) run.py build-data

build-public:
	$(PYTHON) run.py build-public

test:
	$(PYTHON) run.py test

serve:
	$(PYTHON) run.py serve --port $(PORT)

clean:
	rm -rf data/output/*
