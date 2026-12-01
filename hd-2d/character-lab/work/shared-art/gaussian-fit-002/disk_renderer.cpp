// Orthographic Gaussian disk rasterizer for offline surface paint experiments.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>
#include <vector>

namespace {
struct Fragment {
    int pixel;
    int disk;
    float depth;
    float alpha;
};
}

extern "C" int raster_disks(int count, int width, int height, float sigma,
                            const float* xy, const float* depth, const float* camera_normals,
                            const float* rgb, float* result, float* hit_depth, int* hit_disk) {
    try {
        std::vector<Fragment> fragments;
        fragments.reserve(static_cast<std::size_t>(count) * 14);
        constexpr float cutoff = 2.8f;
        const float variance = sigma * sigma;
        for (int i = 0; i < count; ++i) {
            const float u = xy[i * 2];
            const float v = xy[i * 2 + 1];
            const float nx = camera_normals[i * 3];
            const float ny = camera_normals[i * 3 + 1];
            const float nz = camera_normals[i * 3 + 2];
            const float xx = variance * (1 - nx * nx) + 0.16f;
            const float yy = variance * (1 - ny * ny) + 0.16f;
            const float cross = -variance * nx * ny;
            const float det = xx * yy - cross * cross;
            const float denom = std::copysign(std::max(std::abs(nz), 0.16f), nz);
            const float radius_x = cutoff * std::sqrt(xx);
            const float radius_y = cutoff * std::sqrt(yy);
            const int y_min = std::max(0, static_cast<int>(std::ceil(v - radius_y)));
            const int y_max = std::min(height - 1, static_cast<int>(std::floor(v + radius_y)));
            const int x_min = std::max(0, static_cast<int>(std::ceil(u - radius_x)));
            const int x_max = std::min(width - 1, static_cast<int>(std::floor(u + radius_x)));
            for (int y = y_min; y <= y_max; ++y) {
                const float dy = y - v;
                for (int x = x_min; x <= x_max; ++x) {
                    const float dx = x - u;
                    const float q = (yy * dx * dx - 2 * cross * dx * dy + xx * dy * dy) / det;
                    if (q > cutoff * cutoff) continue;
                    const float shift = std::clamp((nx * dx + ny * dy) / denom,
                                                   -cutoff * sigma, cutoff * sigma);
                    fragments.push_back({y * width + x, i, depth[i] - shift,
                                         0.86f * std::exp(-0.5f * q)});
                }
            }
        }
        std::sort(fragments.begin(), fragments.end(), [](const Fragment& a, const Fragment& b) {
            if (a.pixel != b.pixel) return a.pixel < b.pixel;
            if (a.depth != b.depth) return a.depth > b.depth;
            return a.disk < b.disk;
        });
        int prev_pixel = -1;
        float transmitted = 0;
        float best = 0;
        for (const auto& f : fragments) {
            const int pixel = f.pixel;
            if (pixel != prev_pixel) {
                prev_pixel = pixel;
                transmitted = 1;
                best = 0;
            }
            if (transmitted < 0.0001f) continue;
            const float contribution = transmitted * f.alpha;
            for (int channel = 0; channel < 3; ++channel) {
                result[pixel * 4 + channel] += contribution * rgb[f.disk * 3 + channel];
            }
            result[pixel * 4 + 3] += contribution;
            if (contribution > best) {
                best = contribution;
                hit_disk[pixel] = f.disk;
                hit_depth[pixel] = f.depth;
            }
            transmitted *= 1 - f.alpha;
        }
        return 0;
    } catch (...) {
        return 1;
    }
}
