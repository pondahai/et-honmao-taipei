"""
Capture clean WebGL screenshots of signature scenes in honmao & taipei
using headless Chrome via Selenium, and compose a 1280x640 GitHub Social Preview image.
"""
import os
import time
from selenium import webdriver
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.support.ui import WebDriverWait

OUT_DIR = os.path.join(os.path.dirname(__file__), 'screenshots')
os.makedirs(OUT_DIR, exist_ok=True)

SHOTS = [
    ('honmao_overview.png',        'scene=honmao&tod=sunset&cam=42,74,40&look=116,35,-36&hidehud=1'),
    ('honmao_fort.png',            'scene=honmao&tod=noon&cam=60,50,-108&look=115,38,-68&hidehud=1'),
    ('honmao_consulate_vases.png', 'scene=honmao&tod=sunset&cam=94.5,32.5,-8.5&look=104.0,31.2,-17.5&hidehud=1'),
    ('honmao_panlong_vase.png',    'scene=honmao&tod=noon&cam=101.8,37.0,-81.8&look=105.5,35.7,-84.5&hidehud=1'),
    ('taipei_overview.png',        'scene=taipei&tod=noon&cam=255,95,-265&look=135,24,-165&hidehud=1'),
    ('taipei_temple_roof.png',     'scene=taipei&tod=sunset&cam=222,35,-184&look=155,28,-190&hidehud=1'),
    ('taipei_station.png',         'scene=taipei&tod=noon&cam=62,25,-222&look=28,20,-232&hidehud=1'),
]


def main():
    opts = Options()
    opts.add_argument('--headless=new')
    opts.add_argument('--window-size=1280,720')
    opts.add_argument('--enable-webgl')
    opts.add_argument('--ignore-gpu-blocklist')
    opts.add_argument('--use-gl=angle')
    opts.add_argument('--hide-scrollbars')
    opts.add_argument('--force-device-scale-factor=1')

    driver = webdriver.Chrome(options=opts)
    driver.set_window_size(1280, 720)
    try:
        for fn, query in SHOTS:
            url = f'http://localhost:8080/?{query}'
            print(f'Capturing {fn} ...')
            driver.get(url)
            WebDriverWait(driver, 25).until(
                lambda d: d.execute_script('return window.__SCENE_READY__ === true;')
            )
            # Wait briefly for all async textures + shadow map to settle
            time.sleep(2.0)
            out_path = os.path.join(OUT_DIR, fn)
            driver.save_screenshot(out_path)
            print(f'  Saved {out_path} ({os.path.getsize(out_path) // 1024} KB)')
    finally:
        driver.quit()
    print('All screenshots captured!')


if __name__ == '__main__':
    main()
