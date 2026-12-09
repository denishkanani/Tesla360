# IndiaDrive AI – Python Perception Backend

Optional high-accuracy GPU/CPU inference server powered by **FastAPI**, **OpenCV**, **Ultralytics YOLOv8**, and **PyTorch**.

When running locally alongside the React cockpit, the frontend automatically connects to `ws://localhost:8000/ws/perception` and upgrades live camera frame analysis from the built-in browser TensorFlow.js engine to YOLOv8 + OpenCV.

## Setup & Run

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn backend.main:app --host 0.0.0.0 --port 8000
```
