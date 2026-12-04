# Third-party notices

Mini Painter loads the following open-source components at run time. They are not part of
Mini Painter's own licence (see LICENSE) and remain under their own licences.

## Transformers.js
- Source: https://github.com/huggingface/transformers.js (loaded from cdn.jsdelivr.net, `@huggingface/transformers`)
- Copyright Hugging Face, Inc. and contributors
- Licence: Apache License 2.0 — https://www.apache.org/licenses/LICENSE-2.0

## ONNX Runtime Web
- Source: https://github.com/microsoft/onnxruntime (loaded by Transformers.js)
- Copyright (c) Microsoft Corporation
- Licence: MIT License — https://github.com/microsoft/onnxruntime/blob/main/LICENSE

## SlimSAM model weights
- Model: https://huggingface.co/Xenova/slimsam-77-uniform (ONNX conversion of SlimSAM,
  https://github.com/czg1225/SlimSAM), a compressed version of Segment Anything
  (https://github.com/facebookresearch/segment-anything, Copyright (c) Meta Platforms, Inc. and affiliates)
- Licence: Apache License 2.0 — https://www.apache.org/licenses/LICENSE-2.0

## Depth Anything V2 Small model weights (the optional "AI 3D" surface shape)
- Model: https://huggingface.co/onnx-community/depth-anything-v2-small (ONNX conversion of
  https://huggingface.co/depth-anything/Depth-Anything-V2-Small-hf, https://github.com/DepthAnything/Depth-Anything-V2)
- Downloaded from Hugging Face on first use; not bundled with the app.
- Licence: Apache License 2.0 — https://www.apache.org/licenses/LICENSE-2.0
  (only the Small model is Apache-2.0; the Base/Large models are not, and are not used)

Under the Apache License 2.0 these components are provided "AS IS", WITHOUT WARRANTIES OR
CONDITIONS OF ANY KIND. If Mini Painter later bundles copies of these files, include the full
licence texts alongside them.
