# Third-party notices

## MediaPipe Tasks Vision

PixelPass loads `@mediapipe/tasks-vision` version 1.4.0 from jsDelivr at runtime.

- Copyright: Google LLC and contributors
- License: Apache License 2.0
- Project: https://github.com/google-ai-edge/mediapipe
- License text: https://www.apache.org/licenses/LICENSE-2.0

## MediaPipe Selfie Segmenter (Square 256×256)

PixelPass loads the `selfie_segmenter.tflite` model at runtime from the LiteRT Community model repository.

- Model: `litert-community/MediaPipe-ImageSegmenter-Selfie-Square`
- Model size: approximately 250 KB
- License: Apache License 2.0
- Model card and provenance: https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Square
- Upstream Google model: https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite

The model repository states that the published weights are byte-identical to Google's official MediaPipe artifact. PixelPass does not bundle or modify the model weights; the model is fetched by the browser at runtime.

## Processing and privacy

Portrait segmentation is performed locally in the user's browser. PixelPass does not send the selected photograph to a paid background-removal provider.
