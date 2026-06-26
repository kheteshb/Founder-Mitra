import requests
import json
import os
import re

# --- Configuration ---
APP_ID = "MY9LAR24C1"
API_KEY = "c5c8a718f6eaf8846900da9421e7b317847523bf429d556e7722b66e2fd10dd5"
INDEX_NAME = "Post_by_display_date_desc_production"
OUTPUT_DIR = "sam_altman_blogs"

# Algolia API Endpoint
API_URL = f"https://{APP_ID}-dsn.algolia.net/1/indexes/{INDEX_NAME}/query"

# Create output folder
if not os.path.exists(OUTPUT_DIR):
    os.makedirs(OUTPUT_DIR)

def sanitize_filename(filename):
    """Removes illegal characters for filenames."""
    return re.sub(r'[\\/*?:"<>|]', "", filename).strip()

def fetch_and_save_blogs():
    page = 0
    total_posts_saved = 0

    while True:
        print(f"Fetching page {page}...")
        
        # API Parameters as per your request capture
        # We increase hitsPerPage to 100 to make fewer requests
        params = {
            "x-algolia-agent": "Algolia for JavaScript (3.33.0); Browser",
            "x-algolia-application-id": APP_ID,
            "x-algolia-api-key": API_KEY,
            "x-algolia-tagfilters": "site_id[760],privacy_level[public]"
        }

        payload = {
            "params": f"query=*&hitsPerPage=100&page={page}&facetFilters=[%22post_type%3APost%22]"
        }

        try:
            response = requests.post(API_URL, params=params, json=payload)
            response.raise_for_status()
            data = response.json()
            
            hits = data.get("hits", [])
            if not hits:
                print("No more posts found.")
                break

            for post in hits:
                title = post.get("title", "").strip()
                # Use render_text_truncated as the body (this contains the clean text)
                body = post.get("render_text_truncated", "")
                post_id = post.get("objectID", "unknown")
                
                # Logic for filenames
                # If title is empty or just "-", use the ID
                filename_title = title if title and title != "-" else f"post_{post_id}"
                clean_filename = sanitize_filename(filename_title)
                
                file_path = os.path.join(OUTPUT_DIR, f"{clean_filename}.txt")
                
                with open(file_path, "w", encoding="utf-8") as f:
                    f.write(f"{title}\n")
                    f.write("=" * len(title) + "\n\n")
                    f.write(body)
                
                total_posts_saved += 1
                print(f"  -> Saved: {clean_filename}.txt")

            # Check if we have reached the last page
            if page >= data.get("nbPages", 1) - 1:
                break
            
            page += 1

        except Exception as e:
            print(f"Error on page {page}: {e}")
            break

    print(f"\nFinished! Total posts extracted: {total_posts_saved}")

if __name__ == "__main__":
    fetch_and_save_blogs()