"""Marker 2.2.1 CPU worker; stdout dành riêng cho sự kiện JSON theo trang."""

import contextlib
import json
import sys
from importlib.metadata import version


def main():
    source, raw_pages = sys.argv[1:3]
    pages = json.loads(raw_pages)

    def emit(value):
        print(json.dumps(value, ensure_ascii=False), flush=True)

    with contextlib.redirect_stdout(sys.stderr):
        if version("marker-pdf") != "2.2.1":
            raise RuntimeError("Phiên bản Marker chưa được kiểm chứng.")
        from marker.config.parser import ConfigParser  # ty: ignore[unresolved-import]
        from marker.converters.pdf import PdfConverter  # ty: ignore[unresolved-import]
        from marker.models import create_model_dict, shutdown_models  # ty: ignore[unresolved-import]

        models = create_model_dict(load_indra=True, no_server=True)
    try:
        for number in pages:
            try:
                with contextlib.redirect_stdout(sys.stderr):
                    parser = ConfigParser(
                        {
                            "mode": "fast",
                            "output_format": "json",
                            "page_range": str(number - 1),
                            "use_llm": False,
                            "disable_image_extraction": True,
                            "disable_tqdm": True,
                        }
                    )
                    converter = PdfConverter(
                        config=parser.generate_config_dict(),
                        artifact_dict=models,
                        processor_list=parser.get_processors(),
                        renderer=parser.get_renderer(),
                        llm_service=None,
                    )
                    result = converter(source).model_dump()
            except MemoryError:
                raise
            except Exception:
                # Một trang lỗi không làm mất các trang khác; log ở stderr riêng.
                import traceback

                traceback.print_exc(file=sys.stderr)
                result = {"children": []}
            emit({"page": number, "result": result})
    finally:
        with contextlib.redirect_stdout(sys.stderr):
            shutdown_models(models)


if __name__ == "__main__":
    main()
