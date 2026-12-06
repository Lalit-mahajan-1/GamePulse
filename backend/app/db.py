import psycopg
from psycopg.rows import dict_row
from pgvector.psycopg import register_vector

from app.config import DATABASE_URL


def connect(vector: bool = True) -> psycopg.Connection:
    conn = psycopg.connect(DATABASE_URL, row_factory=dict_row)
    if vector:
        register_vector(conn)
    return conn
