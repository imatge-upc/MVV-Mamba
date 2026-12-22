<div align="center">

# MVV-Mamba

### Multi-view Video Selective Scan for Human Mesh Recovery

Jorge Pueyo · Albert Mosella-Montoro · Javier Ruiz-Hidalgo

Universitat Politècnica de Catalunya (UPC)  
2027 International Conference on 3D Vision (3DV)

[Project page](https://pueyo99.github.io/MVV-Mamba/) · [Interactive 3D teaser](https://pueyo99.github.io/MVV-Mamba/#reconstruction) · [Overview video](https://pueyo99.github.io/MVV-Mamba/#overview)

</div>

## Method

MVV-Mamba reconstructs temporally coherent 3D human meshes from synchronized multi-camera video. It associates people across cameras and time, then encodes their image features and 2D detections into a frame–camera grid. Four selective scan paths pass information across that grid with cost linear in the number of frame–camera tokens. Confidence state gating limits how much uncertain 2D keypoints write into the recurrent state. The decoder fuses and refines the per-view estimates into SMPL-X meshes.

![MVV-Mamba architecture, from multi-view feature encoding and confidence-gated selective scans to cross-view fusion and SMPL-X mesh recovery](https://pueyo99.github.io/MVV-Mamba/static/images/mvv-overview.svg)

## Results

Across Human3.6M, Harmony4D, and CHI3D, MVV-Mamba achieves up to **32.8% lower PA-MPJPE** and **22.0% lower PVE** than the strongest compared methods. The MVV decoder runs up to **5× faster** than a matched cross-attention Transformer decoder. See the [benchmark tables](https://pueyo99.github.io/MVV-Mamba/#quantitative) for the full comparison.

## Code

The implementation is forthcoming. The project website source is on the [`website` branch](https://github.com/imatge-upc/MVV-Mamba/tree/website).

## Citation

```bibtex
@inproceedings{pueyo2027mvvmamba,
  title     = {{MVV-Mamba}: Multi-view Video Selective Scan for Human Mesh Recovery},
  author    = {Pueyo, Jorge and Mosella-Montoro, Albert and Ruiz-Hidalgo, Javier},
  booktitle = {2027 International Conference on 3D Vision (3DV)},
  year      = {2027}
}
```
