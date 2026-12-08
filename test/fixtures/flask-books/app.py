import sqlite3
from flask import Flask, g, jsonify, render_template, request

app = Flask(__name__)
DATABASE = "books.db"


def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DATABASE)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    with sqlite3.connect(DATABASE) as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS books (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                author TEXT,
                rating INTEGER DEFAULT 0
            )"""
        )


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/books", methods=["GET", "POST"])
def books():
    db = get_db()
    if request.method == "POST":
        data = request.get_json()
        cur = db.execute("INSERT INTO books (title, author) VALUES (?, ?)", (data["title"], data.get("author")))
        db.commit()
        return jsonify({"id": cur.lastrowid, **data}), 201
    rows = db.execute("SELECT * FROM books ORDER BY id DESC").fetchall()
    return jsonify([dict(r) for r in rows])


@app.route("/api/books/<int:book_id>", methods=["DELETE"])
def delete_book(book_id):
    db = get_db()
    db.execute("DELETE FROM books WHERE id = ?", (book_id,))
    db.commit()
    return "", 204


if __name__ == "__main__":
    init_db()
    app.run(port=5001, debug=True)
